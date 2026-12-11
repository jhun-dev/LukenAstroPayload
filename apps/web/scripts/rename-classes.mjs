#!/usr/bin/env node
/**
 * Gives every class a unique `lk-` name (see scripts/lib/lk-classes.mjs for the rules) and rewrites,
 * consistently:
 *   src/wp/pages|layout|templates/*.html   class attributes, vendor ids, <style> blocks, inline scripts
 *   src/content/blog/*.md                   post HTML (front matter untouched)
 *   src/wp/meta.json                        body classes
 *   public/wp-css/*.css                     selectors
 * The map is stored in scripts/class-map.json and reused, so running this again (e.g. after
 * `npm run build-wp`) gives the same names. Safe to run twice: lk- names are left alone.
 *
 * Code (src/scripts/elementor-lite.ts, src/lib/*.ts, *.astro) is written with the lk- names directly.
 *
 *   npm run lk-rename
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ClassMap, collectHtml, collectCss, renameHtml, renameCss } from './lib/lk-classes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const p = (...a) => path.join(ROOT, ...a);
const ls = (dir, ext) => (fs.existsSync(p(dir)) ? fs.readdirSync(p(dir)).filter(f => f.endsWith(ext)).map(f => p(dir, f)) : []);

const htmlFiles = [...ls('src/wp/pages', '.html'), ...ls('src/wp/layout', '.html'), ...ls('src/wp/templates', '.html')];
const mdFiles = ls('src/content/blog', '.md');
const cssFiles = ls('public/wp-css', '.css');
const metaFile = p('src/wp/meta.json');

// Classes that only appear in code (added at runtime, or in Astro templates)
const RUNTIME = `
  elementor-invisible e-hide-highlight e-animated elementor-headline-dynamic-text elementor-headline-text-active
  elementor-headline-text-inactive elementor-headline-typing-selected typed-cursor typed-cursor--blink
  swiper-pagination swiper-pagination-clickable swiper-pagination-bullets swiper-pagination-horizontal swiper-pagination-lock
  swiper-pagination-bullet swiper-pagination-bullet-active swiper-slide-duplicate swiper-button-next swiper-button-prev
  e-gallery-container e-gallery-grid e-gallery-justified e-gallery-masonry e-gallery--ltr e-gallery--lazyload e-gallery-image-loaded
  elementor-sticky elementor-sticky--active elementor-sticky--effects ld-open ld-shown dialog-prevent-scroll
  elementor-search-form--full-screen elementor-lightbox e-form__step e-form__buttons e-form__buttons__wrapper
  elementor-field-type-next elementor-field-type-previous e-form__buttons__wrapper__button e-form__buttons__wrapper__button-next
  e-form__buttons__wrapper__button-previous elementor-hidden e-form__indicators e-form__indicators--type-progress_bar
  e-form__indicators__indicator__progress e-form__indicators__indicator__progress__meter elementor-form-waiting
  elementor-message elementor-message-success elementor-message-danger ld-form-message e-lazyloaded eael-item-active
  current-menu-item current_page_item eael-advanced-menu-indicator eael-advanced-menu-indicator-open elementor-item-active
  elementor-motion-effects-element active-default search search-results archive category meta-nav nav-previous nav-next
  pagination site-main page-header page-content entry-title post attachment-full attachment-large size-full size-large
  wp-post-image screen-reader-text skip-link dialog-widget-content dialog-message dialog-close-button dialog-type-lightbox
  elementor-popup-modal elementor-nav-menu--main elementor-nav-menu elementor-sub-item elementor-item
  e--ua-blink e--ua-chrome e--ua-webkit e--ua-firefox e--ua-safari e--ua-appleWebkit
`.split(/\s+/).filter(Boolean);

const names = [...RUNTIME];
for (const f of [...htmlFiles, ...mdFiles]) collectHtml(fs.readFileSync(f, 'utf8'), names);
for (const f of cssFiles) collectCss(fs.readFileSync(f, 'utf8'), names);
const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
const bodyClasses = [...Object.values(meta.pages), ...Object.values(meta.posts), ...Object.values(meta.special)]
  .map(m => m?.bodyClass).filter(Boolean);
bodyClasses.forEach(b => names.push(...b.split(/\s+/)));

const cm = new ClassMap(p('scripts/class-map.json'));
const before = Object.keys(cm.map).length;
cm.addAll(names);

let changed = 0;
const update = (f, fn) => {
  const src = fs.readFileSync(f, 'utf8');
  const out = fn(src);
  if (out !== src) { fs.writeFileSync(f, out); changed++; }
};
for (const f of htmlFiles) update(f, s => renameHtml(s, cm));
for (const f of mdFiles) update(f, s => {
  const m = s.match(/^(---\r?\n[\s\S]*?\r?\n---\r?\n)([\s\S]*)$/);
  return m ? m[1] + renameHtml(m[2], cm) : renameHtml(s, cm);
});
for (const f of cssFiles) update(f, s => renameCss(s, cm));
update(metaFile, s => {
  const m = JSON.parse(s);
  const fix = o => { if (o?.bodyClass) o.bodyClass = o.bodyClass.replace(/[^\s]+/g, c => cm.get(c)); if (o?.head) o.head = renameHtml(o.head, cm); };
  [...Object.values(m.pages), ...Object.values(m.posts), ...Object.values(m.special)].forEach(fix);
  return JSON.stringify(m, null, 1);
});

cm.save();
console.log(`class map: ${Object.keys(cm.map).length} names (${Object.keys(cm.map).length - before} new); ${changed} files rewritten`);
