#!/usr/bin/env node
/**
 * Builds the Astro site's WordPress-derived parts from wp-snapshot/ (see fetch-wp.mjs). Runs offline.
 *
 * Output
 *   src/wp/layout/header.html, footer.html, popups.html   shared Elementor header/footer/popups
 *   src/wp/pages/<slug>.html                              page content (Elementor markup, editable)
 *   src/wp/templates/*.html                               blog, single post, category, card templates
 *   src/wp/meta.json                                      SEO head tags, body classes and CSS per page
 *   src/content/blog/<slug>.md                            migrated posts (front matter + original HTML)
 *   public/wp-css/<hash>.css                              the original CSS, trimmed to what each page uses
 *
 *   npm run build-wp
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { load } from 'cheerio';
import postcss from 'postcss';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SNAP = path.resolve(ROOT, process.env.WP_SNAPSHOT || 'wp-snapshot');
const SITE = 'https://lukendigital.com';
const OUT = path.join(ROOT, 'src/wp');
const read = p => fs.readFile(path.join(SNAP, p), 'utf8');
const readJson = async p => JSON.parse(await read(p));
async function write(p, data) { await fs.mkdir(path.dirname(p), { recursive: true }); await fs.writeFile(p, data); }
const sha = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 10);

const pagesRest = await readJson('rest/pages.json');
const postsRest = await readJson('rest/posts.json');
const catsRest = await readJson('rest/categories.json');
const cssIndex = await readJson('css/index.json');
const cssCache = new Map();
async function cssFile(url) {
  const name = cssIndex[url];
  if (!name) return null;
  if (!cssCache.has(name)) cssCache.set(name, await read(`css/${name}`).catch(() => null));
  return cssCache.get(name);
}

/* ---------------------------------------------------------------- URLs */
function localize(str) {
  return str
    .replace(/https?:\/\/(www\.)?lukendigital\.com(?=\/|["'\s)?#]|$)/gi, '')
    .replace(/https?:\\\/\\\/(www\.)?lukendigital\.com(?=\\\/)/gi, '')
    .replace(/(["'(\s])\/\/(www\.)?lukendigital\.com\//gi, '$1/');
}
function resolveUrl(u, base) {
  const raw = u.trim().replace(/^['"]|['"]$/g, '');
  if (!raw || raw.startsWith('data:') || raw.startsWith('#')) return raw;
  try {
    const abs = new URL(raw, base);
    return abs.origin === SITE ? abs.pathname + abs.search + abs.hash : abs.href;
  } catch { return raw; }
}

/* ---------------------------------------------------------------- CSS trimming */
const DYNAMIC_CLASS = new Set([
  'animated', 'animated-slow', 'animated-fast', 'elementor-invisible', 'elementor-active', 'active', 'e-animated', 'e-hide-highlight',
  'e-lazyloaded', 'open', 'show', 'highlighted', 'focus', 'focused', 'is-active', 'current-menu-item', 'current_page_item',
  'current-menu-ancestor', 'current-menu-parent', 'current_page_parent', 'current_page_ancestor', 'elementor-item-active',
  'elementor-sticky', 'elementor-sticky--active', 'elementor-sticky--effects', 'elementor-sticky__spacer',
  'elementor-search-form--focus', 'elementor-search-form--full-screen', 'elementor-lightbox', 'elementor-popup-modal',
  'dialog-widget', 'dialog-lightbox-widget', 'dialog-type-buttons', 'dialog-type-lightbox', 'dialog-widget-content',
  'dialog-lightbox-widget-content', 'dialog-close-button', 'dialog-lightbox-close-button', 'dialog-header', 'dialog-lightbox-header',
  'dialog-message', 'dialog-lightbox-message', 'dialog-buttons-wrapper', 'dialog-lightbox-buttons-wrapper', 'dialog-prevent-scroll',
  'elementor-message', 'elementor-message-success', 'elementor-message-danger', 'elementor-help-inline', 'elementor-form-waiting',
  'elementor-error', 'reverse', 'eael-typed-cursor', 'elementor-headline-typing-selected', 'elementor-headline-text-active',
  'elementor-headline-text-inactive', 'elementor-headline-typing', 'elementor-headline-letters', 'elementor-headline-animation-type-typing',
  'e-gallery-image-loaded', 'e-gallery--ltr', 'e-gallery-grid', 'mc4wp-success', 'mc4wp-error', 'mc4wp-alert', 'mc4wp-notice',
  'elementor-motion-effects-element', 'elementor-motion-effects-container', 'elementor-motion-effects-layer', 'e--ua-blink', 'e--ua-chrome',
  'e--ua-webkit', 'e--ua-firefox', 'e--ua-safari', 'e--ua-edge', 'e--ua-appleWebkit', 'elementor-loading', 'elementor-hidden',
  'elementor-menu-toggle--active', 'elementor-nav-menu--toggle', 'elementor-nav-menu--dropdown', 'has-submenu', 'sub-arrow',
  'elementor-sticky--active', 'swiper-initialized', 'swiper-horizontal', 'eael-advanced-menu-toggle', 'pagefind-ui',
]);
const DYNAMIC_RE = /^(swiper-|e-form__|e-gallery|elementor-popup|dialog-|elementor-lightbox|elementor-slideshow|eael-.*(active|open|show|hover)|.*--(active|open|focus|shown|effects|toggle)$|fade|zoom|slide|bounce|flip|rotate|light|roll|pulse|rubber|shake|swing|tada|wobble|jello|heartBeat|headShake|backIn|backOut|elementor-animation-|ld-|is-|has-|pagefind)/;
const DYNAMIC_ID = /^(elementor-popup-modal-|elementor-lightbox|pagefind)/;

function stripSelector(sel) {
  let s = sel;
  // drop functional pseudo-classes (:not(), :is(), :where(), :has(), :nth-child()...) incl. one level of nesting
  for (let i = 0; i < 3; i++) s = s.replace(/::?[\w-]+\((?:[^()]|\([^()]*\))*\)/g, '');
  s = s.replace(/::?[\w-]+/g, '').replace(/\[[^\]]*\]/g, '');
  return s;
}
function tokensOf(sel) {
  const s = stripSelector(sel);
  const classes = [...s.matchAll(/\.((?:\\.|[\w-])+)/g)].map(m => m[1].replace(/\\(.)/g, '$1'));
  const ids = [...s.matchAll(/#((?:\\.|[\w-])+)/g)].map(m => m[1].replace(/\\(.)/g, '$1'));
  const tags = [...s.matchAll(/(?:^|[\s>+~,(])([a-zA-Z][\w-]*)/g)].map(m => m[1].toLowerCase());
  return { classes, ids, tags };
}
function mayMatch(sel, ctx) {
  const { classes, ids, tags } = tokensOf(sel);
  for (const c of classes) if (!ctx.classes.has(c) && !DYNAMIC_CLASS.has(c) && !DYNAMIC_RE.test(c)) return false;
  for (const i of ids) if (!ctx.ids.has(i) && !DYNAMIC_ID.test(i)) return false;
  for (const t of tags) if (!ctx.tags.has(t) && !['html', 'body', 'svg', 'path', 'g', 'use'].includes(t)) return false;
  return true;
}
function domTokens($) {
  const classes = new Set(), ids = new Set(), tags = new Set(['html', 'body']);
  $('*').each((_, el) => {
    tags.add(el.tagName?.toLowerCase());
    (el.attribs?.class || '').split(/\s+/).forEach(c => c && classes.add(c));
    if (el.attribs?.id) ids.add(el.attribs.id);
  });
  return { classes, ids, tags };
}

function trimCss(sources, ctx) {
  const out = postcss.root();
  const keyframes = new Map();
  const fontFaces = [];
  const usedAnim = new Set(), usedFonts = new Set();
  const visit = (node, parent) => {
    if (node.type === 'rule') {
      if (/^(from|to|\d+%)/.test(node.selector)) return;
      const keep = node.selectors.filter(s => mayMatch(s, ctx));
      if (!keep.length) return;
      const r = node.clone({ selectors: keep });
      r.walkDecls(d => {
        if (/^(-webkit-)?animation(-name)?$/.test(d.prop)) d.value.split(/[\s,]+/).forEach(v => usedAnim.add(v));
        if (d.prop === 'font-family' || d.prop === 'font') d.value.split(',').forEach(v => usedFonts.add(v.trim().replace(/^['"]|['"]$/g, '').toLowerCase()));
        if (d.prop.startsWith('--') && /font|family/i.test(d.prop)) d.value.split(',').forEach(v => usedFonts.add(v.trim().replace(/^['"]|['"]$/g, '').toLowerCase()));
      });
      parent.append(r);
    } else if (node.type === 'atrule') {
      const name = node.name.toLowerCase();
      if (/keyframes$/.test(name)) { keyframes.set(node.params + '|' + name, node.clone()); return; }
      if (name === 'font-face') { fontFaces.push(node.clone()); return; }
      if (['import', 'charset', 'namespace'].includes(name)) return;
      if (['media', 'supports', 'container', 'layer'].includes(name) && node.nodes) {
        const a = node.clone({ nodes: [] });
        node.each(child => visit(child, a));
        if (a.nodes.length) parent.append(a);
        return;
      }
      if (!node.nodes) parent.append(node.clone());
    }
  };
  for (const { css, base } of sources) {
    let root;
    try { root = postcss.parse(css); } catch (e) { console.warn('  ! css parse', base, e.message); continue; }
    root.walkDecls(d => {
      if (d.value.includes('url(')) d.value = d.value.replace(/url\(\s*([^)]+?)\s*\)/g, (m, u) => `url(${JSON.stringify(resolveUrl(u, base))})`);
    });
    root.each(n => visit(n, out));
  }
  for (const [key, kf] of keyframes) if (usedAnim.has(key.split('|')[0])) out.append(kf);
  const families = new Set();
  for (const ff of fontFaces) {
    let fam = ''; ff.walkDecls('font-family', d => { fam = d.value.replace(/^['"]|['"]$/g, '').toLowerCase(); });
    if (usedFonts.has(fam)) { out.prepend(ff); families.add(fam); }
  }
  return out.toString();
}

/* ---------------------------------------------------------------- per-document extraction */
const removedScripts = new Set();
const REMOVE_SCRIPT = /jQuery|elementorFrontend|ElementorProFrontend|mc4wp|wp\.i18n|_wpemojiSettings|lazyloadRunObserver/;
function cleanRegion($, $el) {
  $el.find('script').each((_, s) => {
    const src = $(s).attr('src') || '';
    if (/\/wp-(includes|content)\//.test(src) || REMOVE_SCRIPT.test($(s).html() || '')) {
      if (!src && !/mc4wp|lazyloadRunObserver/.test($(s).html() || '')) removedScripts.add(($(s).html() || '').trim().slice(0, 120).replace(/\s+/g, ' '));
      $(s).remove();
    }
  });
  $el.find('noscript').remove();
  $el.find('link[rel="stylesheet"]').remove(); // their CSS is merged into the page stylesheet
  // Forms: keep the original markup; elementor-lite.ts submits them to the new form endpoint.
  $el.find('form').each((_, f) => {
    const $f = $(f);
    if ($f.closest('.elementor-search-form').length || $f.attr('role') === 'search') { $f.attr('action', '/search/'); return; }
    const name = $f.attr('name') || $f.attr('id') || ($f.hasClass('mc4wp-form') ? 'newsletter' : 'contact');
    $f.attr('name', name).attr('data-ld-form', '').attr('data-netlify', 'true').attr('netlify-honeypot', 'ld_hp').removeAttr('action');
    if (!$f.find('input[name="form-name"]').length) $f.prepend(`<input type="hidden" name="form-name" value="${name}">`);
    if (!$f.find('input[name="ld_hp"]').length) $f.prepend('<p hidden aria-hidden="true"><label>Leave empty <input name="ld_hp" tabindex="-1" autocomplete="off"></label></p>');
  });
  return $el;
}
function popupWrapper(id, inner) {
  return `<div id="elementor-popup-modal-${id}" class="dialog-widget dialog-lightbox-widget dialog-type-buttons dialog-type-lightbox elementor-popup-modal" role="dialog" aria-modal="true" style="display:none" data-ld-popup="${id}">`
    + `<div class="dialog-widget-content dialog-lightbox-widget-content">`
    + `<a role="button" tabindex="0" aria-label="Close" href="#" class="dialog-close-button dialog-lightbox-close-button"><svg class="e-font-icon-svg e-eicon-close" viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg"><path d="M742 167L500 408 258 167C246 154 233 150 217 150 196 150 179 158 167 167 154 179 150 196 150 212 150 229 154 242 171 254L408 500 167 742C138 771 138 800 167 829 196 858 225 858 254 829L496 587 738 829C750 842 767 846 783 846 800 846 817 842 829 829 842 817 846 804 846 783 846 767 842 750 829 737L588 500 833 258C863 229 863 200 833 171 804 137 775 137 742 167Z"></path></svg></a>`
    + `<div class="dialog-header dialog-lightbox-header"></div><div class="dialog-message dialog-lightbox-message">${inner}</div>`
    + `<div class="dialog-buttons-wrapper dialog-lightbox-buttons-wrapper"></div></div></div>`;
}

async function extractDoc(file, url) {
  const html = await read(`html/${file}`);
  const $ = load(html);
  const bodyClass = ($('body').attr('class') || '').split(/\s+/).filter(c => c && !/^(postid|page-id|wp-singular|logged-in|admin-bar|customize-)/.test(c)).join(' ');

  // SEO head tags (kept exactly as Rank Math produced them)
  const head = [];
  head.push(`<title>${$('title').first().html()}</title>`);
  $('head meta').each((_, m) => {
    const a = m.attribs;
    if (a.name && /^(description|robots|twitter:)/.test(a.name)) head.push($.html(m));
    else if (a.property && /^(og:|article:)/.test(a.property)) head.push($.html(m));
  });
  $('head link[rel="canonical"]').each((_, l) => head.push($.html(l)));
  $('script[type="application/ld+json"]').each((_, s) => head.push(`<script type="application/ld+json">${$(s).html().trim()}</script>`));

  // CSS sources in document order (everything outside the kept regions)
  const header = $('header.elementor-location-header').first();
  const footer = $('footer.elementor-location-footer').first();
  const inRegion = el => $(el).closest('header.elementor-location-header, footer.elementor-location-footer, [data-elementor-type="popup"], main, [data-elementor-type="single-post"], [data-elementor-type="wp-page"]').length > 0;
  const sources = [];
  for (const el of $('link[rel="stylesheet"], style').toArray()) {
    if (el.attribs?.id === 'jetpack-boost-critical-css') continue;
    if (el.tagName === 'style' && inRegion(el)) continue; // inline widget styles stay in the markup
    if (el.tagName === 'style') sources.push({ css: $(el).html() || '', base: url });
    else {
      const href = new URL(($(el).attr('href') || '').replace(/&amp;/g, '&'), url).href;
      const css = await cssFile(href);
      if (css) sources.push({ css, base: href });
    }
  }

  // Content: everything between the header and the footer
  const contentNodes = [];
  let n = header[0]?.next;
  while (n && n !== footer[0]) { contentNodes.push(n); n = n.next; }
  const $content = load('<div id="__c"></div>', null, false);
  contentNodes.forEach(node => $content('#__c').append($.html(node)));
  cleanRegion($content, $content('#__c'));

  const popups = $('[data-elementor-type="popup"]').toArray().map(p => {
    const $p = load($.html(p), null, false);
    cleanRegion($p, $p.root());
    const settings = JSON.parse($(p).attr('data-elementor-settings') || '{}');
    return { id: $(p).attr('data-elementor-id'), settings, html: $p.html() };
  });

  return { $, url, bodyClass, head: head.map(localizeHead).join('\n'), header, footer, contentHtml: $content('#__c').html(), popups, sources };
}
// Head tags keep absolute live URLs (canonical, og:url) but images point to the same files we serve.
const localizeHead = s => s;

async function cssFor(doc, extraHtml = '') {
  const $all = load(`${SKIP_HTML}${doc.$.html(doc.header)}${doc.contentHtml}${doc.$.html(doc.footer)}${doc.popups.map(p => p.html).join('')}${extraHtml}<div class="${doc.bodyClass}"></div>`);
  const ctx = domTokens($all);
  const css = trimCss(doc.sources, ctx);
  const name = `${sha(css)}.css`;
  await write(path.join(ROOT, 'public/wp-css', name), css);
  return `/wp-css/${name}`;
}

/* ---------------------------------------------------------------- build */
await fs.rm(OUT, { recursive: true, force: true });
await fs.rm(path.join(ROOT, 'public/wp-css'), { recursive: true, force: true });
const meta = { pages: {}, posts: {}, special: {}, popups: {} };
const slugOfLink = link => new URL(link).pathname.replace(/^\/|\/$/g, '');

// ---- Layout (from the home page)
const home = await extractDoc('home.html', SITE + '/');
const strip = ['current-menu-item', 'current_page_item', 'elementor-item-active', 'current-menu-ancestor', 'current-menu-parent', 'current_page_parent', 'current_page_ancestor'];
const $hdr = load(home.$.html(home.header), null, false);
cleanRegion($hdr, $hdr.root());
$hdr('*').each((_, el) => { strip.forEach(c => $hdr(el).removeClass(c)); });
$hdr('[aria-current]').removeAttr('aria-current');
await write(path.join(OUT, 'layout/header.html'), localize($hdr.html()));
const $ftr = load(home.$.html(home.footer), null, false);
cleanRegion($ftr, $ftr.root());
await write(path.join(OUT, 'layout/footer.html'), localize($ftr.html()));
for (const p of home.popups) {
  meta.popups[p.id] = { settings: p.settings };
  await write(path.join(OUT, `layout/popup-${p.id}.html`), localize(popupWrapper(p.id, p.html)));
}
const sitePopups = ['7326', '6298'];
let SKIP_HTML = '';

// ---- Third-party tags (analytics, pixel, Calendly, accessibility widget, SE Ranking), copied verbatim
{
  const keep = /googletagmanager|gtag\(|fbq\(|metricool|beTracker|calendly|ea11y-widget|ea11yWidget|seranking/;
  const tags = [];
  home.$('script, link[href*="calendly"]').each((_, el) => {
    const t = home.$.html(el);
    if (!keep.test(t)) return;
    if (/registerAllyAction|wp-content\/plugins/.test(t)) return;
    tags.push(t.replace(/&#038;/g, '&'));
  });
  await write(path.join(OUT, 'layout/third-party.html'), tags.join('\n'));
  // Accessibility plugin's skip link (first thing in <body> on the live site)
  const skip = [];
  home.$('body > script').each((_, el) => { if (/onSkipLinkClick/.test(home.$(el).html() || '')) skip.push(home.$.html(el)); });
  home.$('body > nav[aria-label="Skip to content navigation"]').each((_, el) => skip.push(home.$.html(el)));
  await write(path.join(OUT, 'layout/body-start.html'), skip.join('\n'));
  SKIP_HTML = skip.join('');
}

// ---- WP pages
for (const page of pagesRest) {
  const slug = slugOfLink(page.link) || 'home';
  const file = `${slug}.html`;
  const doc = await extractDoc(file, page.link).catch(e => { console.warn('  ! page', slug, e.message); return null; });
  if (!doc) continue;
  const extraPopups = doc.popups.filter(p => !sitePopups.includes(p.id)).map(p => p.id);
  for (const p of doc.popups) if (!meta.popups[p.id]) { meta.popups[p.id] = { settings: p.settings }; await write(path.join(OUT, `layout/popup-${p.id}.html`), localize(popupWrapper(p.id, p.html))); }
  let content = doc.contentHtml;
  if (slug === 'blog') content = await blogTemplate(content);
  await write(path.join(OUT, `pages/${slug}.html`), localize(content));
  meta.pages[slug] = { path: slug === 'home' ? '/' : `/${slug}/`, title: page.title.rendered, date: `${page.date_gmt}Z`, head: doc.head, bodyClass: doc.bodyClass, css: await cssFor(doc), popups: extraPopups };
  console.log('  page', slug);
}

// ---- Posts: original content into the Markdown files, one shared single-post template
let templateDone = false;
for (const post of postsRest) {
  const slug = post.slug;
  const doc = await extractDoc(`${slug}.html`, post.link).catch(() => null);
  if (!doc) continue;
  const $c = load(`<div id="__c">${doc.contentHtml}</div>`, null, false);
  const body = $c('[data-widget_type="theme-post-content.default"] > .elementor-widget-container').first();
  const bodyHtml = localize(body.html() || post.content.rendered);
  meta.posts[slug] = { head: doc.head, bodyClass: doc.bodyClass, css: await cssFor(doc) };
  await writePostMarkdown(post, bodyHtml);
  if (!templateDone) { await singleTemplate($c); templateDone = true; meta.special.single = { bodyClass: doc.bodyClass.replace(/postid-\d+/, ''), css: meta.posts[slug].css }; }
  console.log('  post', slug);
}

// ---- Category archive + 404
{
  const cat = [...catsRest].filter(c => c.count > 0).sort((a, b) => b.count - a.count)[0]; // has pagination, so its CSS is kept
  const doc = await extractDoc(`category__${cat.slug}.html`, cat.link);
  const $c = load(`<div id="__c">${doc.contentHtml}</div>`, null, false);
  const art = $c('article.post').first().clone();
  art.find('h2.entry-title a').attr('href', '{{URL}}').text('{{TITLE}}');
  art.children('a').first().attr('href', '{{URL}}').html('{{IMAGE}}');
  art.children('p').first().text('{{EXCERPT}}');
  const tpl = $c.html(art);
  $c('article.post').remove();
  $c('nav.pagination').remove(); // rebuilt per page by src/pages/category/[...path].astro
  $c('.page-header h1 span').text('{{NAME}}');
  $c('.page-content').prepend('{{ARTICLES}}');
  await write(path.join(OUT, 'templates/category.html'), localize($c('#__c').html()));
  await write(path.join(OUT, 'templates/category-article.html'), tpl);
  meta.special.category = { bodyClass: doc.bodyClass.replace(/category-[\w-]+|category-\d+/g, '').trim(), css: await cssFor(doc), head: doc.head };
  const nf = await extractDoc('404.html', SITE + '/404/');
  await write(path.join(OUT, 'pages/404.html'), localize(nf.contentHtml));
  meta.special.notFound = { bodyClass: nf.bodyClass, css: await cssFor(nf), head: nf.head };
}

await write(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 1));
if (removedScripts.size) console.log('Removed WordPress-only inline scripts:', [...removedScripts]);
console.log('Done.');

/* ---------------------------------------------------------------- helpers */
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

async function blogTemplate(content) {
  const $c = load(`<div id="__c">${content}</div>`, null, false);
  for (const [widget, key] of [['eael-post-grid.default', 'grid'], ['eael-post-block.default', 'block']]) {
    const w = $c(`[data-widget_type="${widget}"]`).first();
    const holder = w.find('.eael-post-appender').first();
    const first = holder.children('article').first();
    const count = holder.children('article').length;
    const excerptWords = first.find('.eael-grid-post-excerpt p').first().text().replace(/\.\.\.$|…$/, '').trim().split(/\s+/).length;
    const t = $c.html(first);
    const post = postsRest.find(p => t.includes(p.link));
    let tpl = t.split(post.link).join('{{URL}}');
    tpl = tpl.split(load(post.title.rendered).text()).join('{{TITLE}}').split(post.title.rendered).join('{{TITLE}}');
    tpl = tpl.replace(/<img[\s\S]*?\/?>/, '{{IMAGE}}');
    tpl = tpl.replace(/<time datetime="[^"]*">[^<]*<\/time>/, '<time datetime="{{DATE}}">{{DATE}}</time>');
    tpl = tpl.replace(/(<div class="eael-grid-post-excerpt"><p>)[\s\S]*?(<\/p>)/, '$1{{EXCERPT}}$2');
    tpl = tpl.replace(/eael-pg-post-\d+/, 'eael-pg-post-{{ID}}').replace(/data-id="\d+"/, 'data-id="{{ID}}"').replace(/ category-[\w-]+( tags?-[\w-]+)*/g, ' {{TERMS}}');
    await write(path.join(OUT, `templates/blog-${key}-article.html`), localize(tpl));
    holder.empty().append(`{{POSTS_${key.toUpperCase()}}}`);
    meta.special[`blog_${key}`] = { count, excerptWords, imgSrcset: /srcset=/.test(t) };
  }
  return $c('#__c').html();
}

async function singleTemplate($c) {
  const w = sel => $c(`[data-widget_type="${sel}"] > .elementor-widget-container`).first();
  w('theme-post-title.default').find('h1').text('{{TITLE}}');
  const info = w('post-info.default');
  const lis = info.find('li');
  if (lis.length >= 2) { lis.eq(0).find('.elementor-post-info__item').text(' {{AUTHOR}} '); lis.eq(1).find('time').text('{{DATE}}'); }
  w('theme-post-featured-image.default').html('{{FEATURED}}');
  w('theme-post-content.default').html('{{CONTENT}}');
  const nav = w('post-navigation.default');
  const prev = nav.find('.elementor-post-navigation__prev').first();
  const prevTpl = prev.html() || '';
  await write(path.join(OUT, 'templates/post-nav-prev.html'), localize(prevTpl
    .replace(/href="[^"]*"/, 'href="{{URL}}"')
    .replace(/(post-navigation__prev--title">)[\s\S]*?(<\/span>)/, '$1{{TITLE}}$2')));
  let nextTpl = '';
  for (const p of postsRest) {
    const h = await read(`html/${p.slug}.html`).catch(() => '');
    const $n = load(h);
    const a = $n('.elementor-post-navigation__next').first();
    if (a.find('a').length) { nextTpl = a.html(); break; }
  }
  await write(path.join(OUT, 'templates/post-nav-next.html'), localize(nextTpl
    .replace(/href="[^"]*"/, 'href="{{URL}}"')
    .replace(/(post-navigation__next--title">)[\s\S]*?(<\/span>)/, '$1{{TITLE}}$2')));
  nav.find('.elementor-post-navigation__prev').html('{{PREV}}');
  nav.find('.elementor-post-navigation__next').html('{{NEXT}}');
  const cards = $c('[data-widget_type="posts.cards"] .elementor-posts-container').first();
  const art = cards.children('article').first();
  const post = postsRest.find(p => $c.html(art).includes(p.link));
  let tpl = $c.html(art).split(post.link).join('{{URL}}');
  tpl = tpl.replace(/(<h3 class="elementor-post__title">\s*<a[^>]*>)[\s\S]*?(<\/a>)/, '$1 {{TITLE}} $2')
    .replace(/<img[\s\S]*?\/?>/, '{{IMAGE}}')
    .replace(/(<div class="elementor-post__badge">)[\s\S]*?(<\/div>)/, '$1{{CATEGORY}}$2')
    .replace(/(<div class="elementor-post__excerpt">\s*<p>)[\s\S]*?(<\/p>)/, '$1{{EXCERPT}}$2')
    .replace(/(<span class="elementor-post-author">)[\s\S]*?(<\/span>)/, '$1 {{AUTHOR}} $2')
    .replace(/(<span class="elementor-post-date">)[\s\S]*?(<\/span>)/, '$1 {{DATE}} $2')
    .replace(/class="elementor-post elementor-grid-item [^"]*"/, 'class="elementor-post elementor-grid-item post-{{ID}} post type-post status-publish format-standard has-post-thumbnail hentry {{TERMS}}"');
  await write(path.join(OUT, 'templates/post-card.html'), localize(tpl));
  meta.special.related = { excerptWords: art.find('.elementor-post__excerpt p').text().trim().split(/\s+/).length };
  cards.empty().append('{{RELATED}}');
  await write(path.join(OUT, 'templates/single-post.html'), localize($c('#__c').html()));
}

async function writePostMarkdown(post, bodyHtml) {
  const file = path.join(ROOT, 'src/content/blog', `${post.slug}.md`);
  let fm = '';
  try { fm = (await fs.readFile(file, 'utf8')).match(/^---\n[\s\S]*?\n---\n/)[0]; }
  catch {
    const media = post._embedded?.['wp:featuredmedia']?.[0];
    fm = `---\ntitle: ${JSON.stringify(load(post.title.rendered).text())}\ndescription: ""\npubDate: ${post.date_gmt}Z\nupdatedDate: ${post.modified_gmt}Z\nauthor: ${JSON.stringify(post._embedded?.author?.[0]?.name || '')}\ncategories: []\n${media ? `heroImage: ${JSON.stringify(localize(media.source_url))}\n` : ''}---\n`;
  }
  if (!/wpId:/.test(fm)) fm = fm.replace(/\n---\n$/, `\nwpId: ${post.id}\n---\n`);
  // Original WordPress HTML, flattened so Markdown passes it through untouched.
  const flat = bodyHtml.split('\n').map(l => l.trim()).filter(Boolean).join('\n');
  await write(file, `${fm}\n${flat}\n`);
}
