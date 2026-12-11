/**
 * Where the site's content comes from.
 *
 *   PAYLOAD_URL set   → Payload REST API (pages, posts, layout-parts)
 *   not set           → local stories in src/content/stories/ + blog posts in src/content/blog/
 *
 * Both give the same shapes, rendered by src/lib/blocks/render.ts.
 * Env (see .env.example): PAYLOAD_URL, PAYLOAD_API_KEY (optional), PAYLOAD_DRAFT=true for drafts.
 */
import { getCollection } from 'astro:content';
import meta from '../wp/meta.json';
import { renderDocument, assetUrl, type Blok } from './blocks/render';
import { renderRichText } from './blocks/richtext';

export const SITE = 'https://lukendigital.com';
const env = import.meta.env;
const PAYLOAD_URL: string = (env.PAYLOAD_URL || '').replace(/\/$/, '');
const PAYLOAD_API_KEY: string = env.PAYLOAD_API_KEY || '';
const DRAFT = env.PAYLOAD_DRAFT === 'true' || env.PAYLOAD_DRAFT === true;
export const contentSource = PAYLOAD_URL ? 'payload' : 'local';
/** Draft preview mode (optional). */
export const isPreview = !!PAYLOAD_URL && DRAFT;
const renderOpts = { editable: false, site: SITE };

interface Story {
  name: string;
  slug: string;
  full_slug?: string;
  path?: string;
  content: Blok;
  first_published_at?: string;
}

type PayloadDoc = Record<string, any>;

async function payloadFetch<T>(path: string): Promise<T> {
  const url = `${PAYLOAD_URL}${path}`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (PAYLOAD_API_KEY) headers.Authorization = `users API-Key ${PAYLOAD_API_KEY}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`Payload: ${res.status} ${res.statusText} for ${path}`);
  return res.json() as Promise<T>;
}

async function payloadAll(collection: string): Promise<PayloadDoc[]> {
  const out: PayloadDoc[] = [];
  let page = 1;
  for (;;) {
    const qs = new URLSearchParams({
      limit: '100',
      page: String(page),
      depth: '0',
      ...(DRAFT ? { draft: 'true' } : {}),
    });
    const data = await payloadFetch<{ docs: PayloadDoc[]; hasNextPage?: boolean; totalPages?: number }>(
      `/api/${collection}?${qs}`,
    );
    out.push(...(data.docs ?? []));
    if (!data.hasNextPage && page >= (data.totalPages ?? page)) return out;
    page += 1;
  }
}

const local = (glob: Record<string, unknown>) => Object.values(glob) as Story[];

export const isPreviewServer = !!import.meta.env.LK_PREVIEW_SERVER;

const once = <T>(fn: () => Promise<T>) => {
  if (isPreview && (env.DEV || isPreviewServer)) {
    let p: Promise<T> | undefined, at = 0;
    return () => {
      if (!p || Date.now() - at > 1000) {
        at = Date.now();
        p = fn();
        p.catch(() => {
          p = undefined;
        });
      }
      return p;
    };
  }
  let p: Promise<T> | undefined;
  return () => (p ??= fn());
};

/* ---------------------------------------------------------------- Pages */
export interface PageEntry {
  slug: string;
  title: string;
  path: string;
  date: string;
  head: string;
  bodyClass: string;
  css: string;
  popups: string[];
  searchTitleOnly: boolean;
  content: Blok;
  /** GrapesJS HTML. When set, this replaces the block-tree render. */
  editorHtml?: string;
  editorCss?: string;
}

/** Applies the optional SEO overrides of a page to its head tags. */
function seoHead(c: Blok) {
  let head: string = c.seo_head ?? '';
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const set = (re: RegExp, tag: string) => {
    head = re.test(head) ? head.replace(re, tag) : `${tag}\n${head}`;
  };
  if (c.seo_title) {
    set(/<title>[\s\S]*?<\/title>/, `<title>${esc(c.seo_title)}</title>`);
    set(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(c.seo_title)}">`);
    set(/<meta name="twitter:title"[^>]*>/, `<meta name="twitter:title" content="${esc(c.seo_title)}">`);
  }
  if (c.seo_description) {
    set(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(c.seo_description)}">`);
    set(
      /<meta property="og:description"[^>]*>/,
      `<meta property="og:description" content="${esc(c.seo_description)}">`,
    );
    set(
      /<meta name="twitter:description"[^>]*>/,
      `<meta name="twitter:description" content="${esc(c.seo_description)}">`,
    );
  }
  return head;
}

function pageBlokFromPayload(doc: PayloadDoc): Blok {
  return {
    component: 'page',
    title: doc.title,
    path: doc.path,
    body: doc.body ?? [],
    seo_title: doc.seoTitle,
    seo_description: doc.seoDescription,
    seo_head: doc.seoHead,
    date: doc.publishedAt,
    body_class: doc.bodyClass,
    css: doc.css,
    popups: doc.popups,
    search_title_only: !!doc.searchTitleOnly,
    wrappers: doc.wrappers ?? [],
  };
}

function toPageEntryFromStory(s: Story): PageEntry | undefined {
  const c = s.content;
  if (c?.component !== 'page') return undefined;
  return {
    slug: s.slug,
    title: c.title || s.name,
    path: c.path || `/${s.slug}/`,
    date: c.date || s.first_published_at || '',
    head: seoHead(c),
    bodyClass: c.body_class ?? '',
    css: c.css ?? '',
    popups: String(c.popups ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
    searchTitleOnly: !!c.search_title_only,
    content: c,
  };
}

function toPageEntryFromPayload(doc: PayloadDoc): PageEntry {
  const content = pageBlokFromPayload(doc);
  return {
    slug: doc.slug,
    title: doc.title,
    path: doc.path || `/${doc.slug}/`,
    date: doc.publishedAt || '',
    head: seoHead(content),
    bodyClass: doc.bodyClass ?? '',
    css: doc.css ?? '',
    popups: String(doc.popups ?? '')
      .split(',')
      .map((x: string) => x.trim())
      .filter(Boolean),
    searchTitleOnly: !!doc.searchTitleOnly,
    content,
    editorHtml: typeof doc.editorHtml === 'string' && doc.editorHtml.trim() ? doc.editorHtml : undefined,
    editorCss: typeof doc.editorCss === 'string' ? doc.editorCss : undefined,
  };
}

export const getPages = once(async () => {
  const pages: Record<string, PageEntry> = {};
  if (PAYLOAD_URL) {
    for (const doc of await payloadAll('pages')) {
      if (!DRAFT && doc._status && doc._status !== 'published') continue;
      pages[doc.slug] = toPageEntryFromPayload(doc);
    }
    return pages;
  }
  const stories = local(
    import.meta.glob('../content/stories/pages/*.json', { eager: true, import: 'default' }),
  );
  for (const s of stories) {
    const entry = toPageEntryFromStory(s);
    if (entry) pages[s.slug] = entry;
  }
  return pages;
});

export async function getPage(slug: string): Promise<PageEntry | undefined> {
  if (!PAYLOAD_URL || !isPreviewServer) return (await getPages())[slug];
  const qs = new URLSearchParams({
    'where[slug][equals]': slug,
    limit: '1',
    depth: '0',
    ...(DRAFT ? { draft: 'true' } : {}),
  });
  const data = await payloadFetch<{ docs: PayloadDoc[] }>(`/api/pages?${qs}`);
  const doc = data.docs?.[0];
  return doc ? toPageEntryFromPayload(doc) : undefined;
}

export const renderPage = (p: PageEntry) => {
  if (p.editorHtml) {
    const css = p.editorCss?.trim() ? `<style>${p.editorCss}</style>` : '';
    return css + p.editorHtml;
  }
  return renderDocument(p.content, renderOpts);
};

/* ---------------------------------------------------------------- Header, footer, popups, scripts */
export interface LayoutEntry {
  name: string;
  html: string;
  popupSettings: Record<string, unknown>;
}

export const getLayout = once(async () => {
  const parts: Record<string, LayoutEntry> = {};
  if (PAYLOAD_URL) {
    for (const doc of await payloadAll('layout-parts')) {
      if (!DRAFT && doc._status && doc._status !== 'published') continue;
      const content: Blok = {
        component: 'layout_part',
        title: doc.title,
        body: doc.body ?? [],
        wrappers: doc.wrappers ?? [],
        popup_settings: doc.popupSettings,
      };
      parts[doc.slug] = {
        name: doc.slug,
        html: renderDocument(content, renderOpts),
        popupSettings: (doc.popupSettings as Record<string, unknown>) || {},
      };
    }
    return parts;
  }
  const stories = local(
    import.meta.glob('../content/stories/layout/*.json', { eager: true, import: 'default' }),
  );
  for (const s of stories) {
    if (s.content.component !== 'layout_part') continue;
    let popupSettings = {};
    try {
      popupSettings = s.content.popup_settings ? JSON.parse(s.content.popup_settings) : {};
    } catch {
      /* invalid JSON in the CMS */
    }
    parts[s.slug] = {
      name: s.slug,
      html: renderDocument(s.content, renderOpts),
      popupSettings,
    };
  }
  return parts;
});

/* ---------------------------------------------------------------- Blog posts */
export interface PostData {
  title: string;
  seoTitle?: string;
  description: string;
  pubDate: Date;
  updatedDate?: Date;
  author?: string;
  categories: string[];
  heroImage?: string;
  heroAlt?: string;
  draft: boolean;
  wpId?: number;
}
export interface Post {
  id: string;
  data: PostData;
  html: string;
  raw: string;
  head?: string;
  bodyClass?: string;
  css?: string;
}

const postMeta = meta.posts as Record<string, { head: string; bodyClass: string; css: string }>;

async function payloadPosts(): Promise<Post[]> {
  return (await payloadAll('posts'))
    .filter((d) => DRAFT || !d._status || d._status === 'published')
    .map((d) => {
      const html = d.contentHtml || '';
      return {
        id: d.slug,
        data: {
          title: d.title,
          seoTitle: d.seoTitle || undefined,
          description: d.description ?? '',
          pubDate: d.publishedAt ? new Date(d.publishedAt) : new Date(),
          updatedDate: d.updatedAtOverride ? new Date(d.updatedAtOverride) : undefined,
          author: d.author || undefined,
          categories: String(d.categories ?? '')
            .split(',')
            .map((x: string) => x.trim())
            .filter(Boolean),
          heroImage: d.heroImage ? assetUrl(d.heroImage, { site: SITE }) || undefined : undefined,
          heroAlt: d.heroAlt || undefined,
          draft: d._status === 'draft',
          wpId: d.wpId ? Number(d.wpId) : undefined,
        },
        html,
        raw: html,
        head: d.seoHead || undefined,
        bodyClass: d.bodyClass || undefined,
        css: d.css || undefined,
      };
    });
}

async function localPosts(): Promise<Post[]> {
  const entries = await getCollection('blog', ({ data }) => !data.draft);
  return entries.map((e) => ({
    id: e.id,
    data: e.data as PostData,
    html: e.rendered?.html ?? e.body ?? '',
    raw: e.body ?? '',
    head: postMeta[e.id]?.head,
    bodyClass: postMeta[e.id]?.bodyClass,
    css: postMeta[e.id]?.css,
  }));
}

/** Published posts, newest first. */
export const getPosts = once(async () =>
  (PAYLOAD_URL ? await payloadPosts() : await localPosts()).sort(
    (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf(),
  ),
);
