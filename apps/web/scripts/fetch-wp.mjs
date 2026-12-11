#!/usr/bin/env node
/**
 * Saves a complete snapshot of the live WordPress site for offline conversion:
 *   wp-snapshot/rest/*.json       REST API data (pages, posts, categories, media)
 *   wp-snapshot/html/*.html       rendered HTML of every page, post and archive
 *   wp-snapshot/css/*.css         every stylesheet those pages load (+ index.json url map)
 *   public/wp-content/...         every image/font/file referenced by the HTML or CSS
 *
 *   npm run fetch-wp
 * Read-only: it only downloads public pages, exactly like a browser.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SITE = (process.env.WP_URL || 'https://lukendigital.com').replace(/\/$/, '');
const ORIGIN = new URL(SITE).origin;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SNAP = path.join(ROOT, 'wp-snapshot');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(...a);

async function get(url, type = 'text') {
  let err;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' } });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      if (type === 'json') return { data: await r.json(), headers: r.headers };
      if (type === 'buf') return Buffer.from(await r.arrayBuffer());
      return await r.text();
    } catch (e) { err = e; if (/HTTP 4\d\d/.test(e.message)) break; await sleep(700 * (i + 1)); }
  }
  throw err;
}
async function getAll(endpoint) {
  const out = [];
  for (let page = 1; ; page++) {
    const sep = endpoint.includes('?') ? '&' : '?';
    const { data, headers } = await get(`${SITE}/wp-json/wp/v2/${endpoint}${sep}per_page=100&page=${page}`, 'json');
    out.push(...data);
    if (page >= Number(headers.get('x-wp-totalpages') || 1)) break;
  }
  return out;
}
async function write(p, data) { await fs.mkdir(path.dirname(p), { recursive: true }); await fs.writeFile(p, data); }
async function exists(p) { try { await fs.access(p); return true; } catch { return false; } }
const slugOf = url => (new URL(url).pathname.replace(/^\/|\/$/g, '') || 'home').replace(/\//g, '__');

const files = new Set();           // same-origin file paths to download into public/
const FILE_RE = /\.(png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|pdf|woff2?|ttf|eot|otf)$/i;
function addFile(u, base) {
  if (!u || u.startsWith('data:')) return;
  try {
    const url = new URL(u.trim().replace(/^['"]|['"]$/g, ''), base);
    if (url.origin !== ORIGIN) return;
    if (FILE_RE.test(url.pathname)) files.add(url.pathname);
  } catch { /* ignore */ }
}

const cssIndex = {}; // url -> file name
async function saveCss(url) {
  if (cssIndex[url]) return;
  const name = crypto.createHash('sha1').update(url).digest('hex').slice(0, 12) + '.css';
  cssIndex[url] = name;
  try {
    const css = await get(url);
    await write(path.join(SNAP, 'css', name), css);
    for (const m of css.matchAll(/url\(\s*([^)]+?)\s*\)/g)) addFile(m[1], url);
    for (const m of css.matchAll(/@import\s+(?:url\()?['"]?([^'")]+)/g)) await saveCss(new URL(m[1], url).href);
  } catch (e) { log('  ! css', url, e.message); }
}

async function savePage(url) {
  const html = await get(url);
  await write(path.join(SNAP, 'html', slugOf(url) + '.html'), html);
  for (const m of html.matchAll(/<link[^>]+rel=["']stylesheet["'][^>]*>/gi)) {
    const href = (m[0].match(/href=["']([^"']+)/) || [])[1];
    if (href) { const abs = new URL(href.replace(/&amp;/g, '&'), url); if (abs.origin === ORIGIN) await saveCss(abs.href); }
  }
  for (const m of html.matchAll(/(?:src|href|data-src|data-lazy-src|poster)=["']([^"']+)["']/gi)) addFile(m[1].replace(/&amp;/g, '&'), url);
  for (const m of html.matchAll(/(?:srcset|data-srcset)=["']([^"']+)["']/gi)) m[1].split(',').forEach(s => addFile(s.trim().split(/\s+/)[0], url));
  for (const m of html.matchAll(/url\(\s*(?:&quot;|['"])?([^)'"&]+)/g)) addFile(m[1], url);
  for (const m of html.matchAll(/https?:\\?\/\\?\/[^"'\s]+?\.(?:png|jpe?g|gif|webp|svg)/gi)) addFile(m[0].replace(/\\\//g, '/'), url); // inside JSON (data-settings)
  for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) for (const u of m[1].matchAll(/url\(\s*([^)]+?)\s*\)/g)) addFile(u[1], url);
}

log(`Snapshotting ${SITE} -> ${path.relative(ROOT, SNAP)}`);
const [pages, posts, categories, media] = await Promise.all([
  getAll('pages?status=publish'),
  getAll('posts?status=publish&_embed=author,wp:featuredmedia,wp:term'),
  getAll('categories'),
  getAll('media?_fields=id,source_url,alt_text,media_details'),
]);
await write(path.join(SNAP, 'rest/pages.json'), JSON.stringify(pages, null, 1));
await write(path.join(SNAP, 'rest/posts.json'), JSON.stringify(posts, null, 1));
await write(path.join(SNAP, 'rest/categories.json'), JSON.stringify(categories, null, 1));
await write(path.join(SNAP, 'rest/media.json'), JSON.stringify(media, null, 1));
log(`  ${pages.length} pages, ${posts.length} posts, ${categories.length} categories`);

const urls = [
  ...pages.map(p => p.link), ...posts.map(p => p.link),
  ...categories.filter(c => c.count > 0).map(c => c.link),
  `${SITE}/this-page-does-not-exist-404/`,
];
for (const u of urls) {
  try { await savePage(u); log('  saved', new URL(u).pathname); }
  catch (e) {
    if (u.includes('does-not-exist')) { // the 404 page returns status 404 but we still want its HTML
      const r = await fetch(u); await write(path.join(SNAP, 'html', '404.html'), await r.text()); log('  saved 404');
    } else log('  ! page', u, e.message);
  }
}
await write(path.join(SNAP, 'css/index.json'), JSON.stringify(cssIndex, null, 1));

log(`Downloading ${files.size} files into public/ ...`);
let done = 0, skipped = 0; const failed = [];
const queue = [...files];
await Promise.all(Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const p = queue.shift();
    const dest = path.join(ROOT, 'public', decodeURIComponent(p));
    if (await exists(dest)) { skipped++; continue; }
    try { await write(dest, await get(ORIGIN + p, 'buf')); done++; } catch (e) { failed.push(p); }
  }
}));
await write(path.join(SNAP, 'files.json'), JSON.stringify({ downloaded: done, skipped, failed }, null, 1));
log(`Done. ${done} downloaded, ${skipped} already present, ${failed.length} failed.`);
log('Snapshot saved in wp-snapshot/. You can now tell Claude it is done.');
