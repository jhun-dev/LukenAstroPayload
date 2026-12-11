// Helpers for rendering the site: templates (src/wp/templates), blog listings and the shared layout.
// Content (pages, header/footer/popups, posts) comes from src/lib/content.ts (Payload or local stories).
import meta from '../wp/meta.json';
import { SITE, getPosts, type Post } from './content';

export { SITE, getPosts, getPages, getPage, getLayout, renderPage, contentSource, isPreview, type Post, type PageEntry } from './content';

/** Template settings that belong to the code, not the content (listing sizes, single-post / archive shells). */
export const special = meta.special as Record<string, any>;

const raw = (glob: Record<string, string>) =>
  Object.fromEntries(Object.entries(glob).map(([k, v]) => [k.split('/').pop()!.replace(/\.html$/, ''), v]));
export const tpl = raw(import.meta.glob('../wp/templates/*.html', { query: '?raw', import: 'default', eager: true }));

const esc = (s = '') => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const fill = (t: string, vars: Record<string, string>) => t.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? vars[k] : m));
export const formatDate = (d: Date) => d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
export const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Header with the current menu item highlighted, exactly like WordPress marks it. */
export function headerFor(headerHtml: string, pathname: string) {
  const path = pathname.endsWith('/') ? pathname : pathname + '/';
  return headerHtml.replace(/<li class="([^"]*lk-wp-menu-item[^"]*)">(\s*)<a([^>]*?)href="([^"]+)"([^>]*?)class="([^"]*lk-(?:sub-)?item[^"]*)"/g,
    (m, liCls, ws, pre, href, mid, aCls) => {
      const target = href.replace(/^https?:\/\/[^/]+/, '');
      if (target !== path) return m;
      return `<li class="${liCls} lk-wp-current-menu-item lk-wp-current_page_item">${ws}<a${pre}href="${href}"${mid}aria-current="page" class="${aCls} lk-item-active"`;
    });
}

/** Plain-text excerpt of a post, n words, like WordPress builds it. */
export function excerpt(post: Post, words: number) {
  const decode = (t: string) => t
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ').replace(/&rsquo;/g, '’').replace(/&lsquo;/g, '‘').replace(/&ldquo;/g, '“').replace(/&rdquo;/g, '”')
    .replace(/&hellip;/g, '…').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const html = (post.raw || post.html || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ');
  // Like WordPress: tags are stripped without adding spaces; words are split on the whitespace already there
  const text = decode(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '').replace(/[*_`>]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return text.split(' ').slice(0, words).join(' ');
}

export const postUrl = (p: Post) => `/${p.id}/`;
const img = (p: Post, cls = '') => p.data.heroImage
  ? `<img decoding="async" src="${p.data.heroImage}"${cls ? ` class="${cls}"` : ''} alt="${esc(p.data.heroAlt ?? '')}">`
  : '';
const terms = (p: Post) => p.data.categories.map(c => `lk-wp-category-${slugify(c)}`).join(' ');

export function blogArticles(posts: Post[], kind: 'grid' | 'block') {
  const conf = special[`blog_${kind}`];
  const t = tpl[`blog-${kind}-article`];
  return posts.slice(0, conf.count).map(p => fill(t, {
    URL: postUrl(p), TITLE: esc(p.data.title), IMAGE: img(p, kind === 'grid' ? 'lk-wp-attachment-full lk-wp-size-full' : ''),
    DATE: formatDate(p.data.pubDate), EXCERPT: `${excerpt(p, conf.excerptWords)}...`, ID: String(p.data.wpId ?? p.id), TERMS: terms(p),
  })).join('');
}

export function relatedCards(posts: Post[]) {
  const words = special.related?.excerptWords ?? 20;
  return posts.slice(0, 3).map(p => fill(tpl['post-card'], {
    URL: postUrl(p), TITLE: esc(p.data.title), IMAGE: img(p, 'lk-wp-attachment-full lk-wp-size-full'), CATEGORY: esc(p.data.categories[0] ?? ''),
    EXCERPT: excerpt(p, words), AUTHOR: esc(p.data.author ?? ''), DATE: formatDate(p.data.pubDate), ID: String(p.data.wpId ?? p.id), TERMS: terms(p),
  })).join('');
}

export function categoryArticles(posts: Post[]) {
  return posts.map(p => fill(tpl['category-article'], {
    URL: postUrl(p), TITLE: esc(p.data.title), IMAGE: img(p, 'lk-wp-attachment-large lk-wp-size-large lk-wp-post-image'), EXCERPT: `${excerpt(p, 55)} [&hellip;]`,
  })).join('');
}

/** <head> tags for posts written after the migration (migrated posts keep Rank Math's exact tags). */
export function postHead(p: Post) {
  const url = `${SITE}/${p.id}/`;
  const title = p.data.seoTitle || `${p.data.title} | Luken Digital`;
  const image = p.data.heroImage ? new URL(p.data.heroImage, SITE).href : `${SITE}/wp-content/uploads/2023/01/LUKEN-LOGO_LUKEN_stacked-half-color.jpg`;
  const ld = {
    '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.data.title, description: p.data.description,
    datePublished: p.data.pubDate.toISOString(), dateModified: (p.data.updatedDate ?? p.data.pubDate).toISOString(),
    mainEntityOfPage: url, image, author: { '@type': 'Person', name: p.data.author || 'Luken Digital' },
    publisher: { '@type': 'Organization', name: 'Luken Digital, LLC', logo: { '@type': 'ImageObject', url: `${SITE}/wp-content/uploads/2023/01/LUKEN-LOGO_LUKEN_FULL-COLOR.png` } },
  };
  return [
    `<title>${esc(title)}</title>`,
    p.data.description && `<meta name="description" content="${esc(p.data.description)}"/>`,
    `<meta name="robots" content="follow, index, max-snippet:-1, max-video-preview:-1, max-image-preview:large"/>`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:locale" content="en_US" />`, `<meta property="og:type" content="article" />`,
    `<meta property="og:title" content="${esc(title)}" />`, p.data.description && `<meta property="og:description" content="${esc(p.data.description)}" />`,
    `<meta property="og:url" content="${url}" />`, `<meta property="og:site_name" content="Luken Digital, LLC" />`,
    `<meta property="og:image" content="${image}" />`, `<meta property="article:published_time" content="${p.data.pubDate.toISOString()}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`, `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<script type="application/ld+json">${JSON.stringify(ld)}</script>`,
  ].filter(Boolean).join('\n');
}

export function singlePostHtml(p: Post, all: Post[]) {
  const i = all.findIndex(x => x.id === p.id);
  const older = all[i + 1], newer = all[i - 1];
  const featured = p.data.heroImage
    ? `<img width="800" src="${p.data.heroImage}" class="lk-wp-attachment-large lk-wp-size-large" alt="${esc(p.data.heroAlt ?? '')}" fetchpriority="high">`
    : '';
  return fill(tpl['single-post'], {
    TITLE: esc(p.data.title), AUTHOR: esc(p.data.author ?? ''), DATE: formatDate(p.data.pubDate), FEATURED: featured, CONTENT: p.html,
    PREV: older ? fill(tpl['post-nav-prev'], { URL: postUrl(older), TITLE: esc(older.data.title) }) : '',
    NEXT: newer ? fill(tpl['post-nav-next'], { URL: postUrl(newer), TITLE: esc(newer.data.title) }) : '',
    RELATED: relatedCards(all),
  });
}

/** Blog page: the post grid and post block widgets are filled with the latest posts. */
export const fillBlog = (html: string, posts: Post[]) =>
  fill(html, { POSTS_GRID: blogArticles(posts, 'grid'), POSTS_BLOCK: blogArticles(posts, 'block') });

/**
 * Third-party tags (analytics, pixel, Calendly, widgets) are switched to "deferred" placeholders.
 * elementor-lite.ts loads them, in their original order, on the visitor's first interaction.
 */
export function deferThirdParty(html: string) {
  return html
    .replace(/<script\b([^>]*)\bsrc=(["'])([^"']+)\2([^>]*)>\s*<\/script>/gi, (m, a, q, src, b) =>
      `<script type="text/ld-deferred" data-src="${src.replace(/&amp;/g, '&')}"${/\bdata-[\w-]+=/.test(a + b) ? ' ' + (a + b).match(/data-[\w-]+="[^"]*"/g)?.join(' ') : ''}></script>`)
    .replace(/<script(?![^>]*type="text\/ld-deferred")(?![^>]*application\/ld\+json)([^>]*)>/gi, '<script type="text/ld-deferred"$1>')
    .replace(/<link([^>]*?)href=(["'])([^"']+)\2([^>]*)>/gi, (m, a, q, href, b) => /stylesheet/.test(a + b) ? `<link rel="ld-deferred-style" data-href="${href}">` : m);
}

/** Below-the-fold third-party embeds inside page content (e.g. the Trustindex reviews widget) load when scrolled near. */
export function lazyEmbeds(html: string) {
  return html.replace(/<script\b([^>]*)\bsrc=(["'])(https:\/\/cdn\.trustindex\.io\/[^"']+)\2([^>]*)>\s*<\/script>/gi,
    (m, a, q, src) => `<script type="text/ld-lazy" data-src="${src}"></script>`);
}
