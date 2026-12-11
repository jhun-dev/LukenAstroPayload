/**
 * Renders nested content blocks to the site's HTML (same shape as the WordPress/Elementor export).
 *
 * Layout blocks mirror the Elementor structure so the output is identical to the original pages:
 *   page / layout_part
 *     section | container | column | wrapper     structural elements (tag, class, attributes, body)
 *       heading | text_editor | image | button   widgets with editable fields
 *       widget                                   any other widget (forms, menus, custom HTML…)
 *       raw_html                                 markup between elements (overlays, shape dividers…)
 *
 * Structural blocks can carry `wrappers`: plain elements Elementor puts between a section and its
 * columns (.lk-container) or a column and its widgets (.lk-w-wrap).
 *
 * Widgets with fields keep the original inner markup in `template` with {{lk:field}} placeholders,
 * so editing a heading or button never changes the design.
 */

export type Asset = { filename?: string; alt?: string; [k: string]: unknown } | null | undefined;
export interface Blok {
  _uid?: string;
  component: string;
  _editable?: string;
  [field: string]: any;
}
export interface Wrapper { tag: string; class?: string; attrs?: Record<string, string>; before?: string; after?: string }
export interface RenderOptions {
  /** Reserved for live-preview editable attributes. */
  editable?: boolean;
  /** Site origin; asset URLs on this origin are made relative. */
  site?: string;
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
export const escAttr = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');

function json<T>(v: unknown, fallback: T): T {
  if (v && typeof v === 'object') return v as T;
  if (typeof v !== 'string' || !v.trim()) return fallback;
  try { return JSON.parse(v) as T; } catch { return fallback; }
}

function editableAttrs(_b: Blok, _o: RenderOptions): Record<string, string> {
  return {};
}

export function openTag(tag: string, cls: string | undefined, attrs: Record<string, string> = {}, extra: Record<string, string> = {}) {
  let s = `<${tag}`;
  if (cls) s += ` class="${escAttr(cls)}"`;
  for (const [k, v] of Object.entries({ ...attrs, ...extra })) s += v === '' ? ` ${k}=""` : ` ${k}="${escAttr(v)}"`;
  return s + '>';
}
const closeTag = (tag: string) => (VOID.has(tag) ? '' : `</${tag}>`);

export function assetUrl(a: Asset | string, o: RenderOptions = {}) {
  const f = typeof a === 'string' ? a : a?.filename ?? '';
  return o.site && f.startsWith(o.site + '/') ? f.slice(o.site.length) : f;
}

/** Fills {{lk:name}} placeholders. Attribute placeholders are escaped, content placeholders are HTML. */
function fillTemplate(tpl: string, values: Record<string, string>) {
  return tpl
    .replace(/(=")([^"]*?)\{\{lk:(\w+)\}\}([^"]*")/g, (m, a, pre, k, post) => (k in values ? a + pre + escAttr(values[k]) + post : m))
    .replace(/\{\{lk:(\w+)\}\}/g, (m, k) => (k in values ? values[k] : m));
}

function structural(b: Blok, o: RenderOptions, defTag: string) {
  const tag = b.tag || defTag;
  const wrappers = json<Wrapper[]>(b.wrappers, []);
  let html = openTag(tag, b.css_class, json(b.attrs, {}), editableAttrs(b, o));
  for (const w of wrappers) html += (w.before ?? '') + openTag(w.tag, w.class, w.attrs ?? {});
  html += renderBloks(b.body, o);
  for (const w of [...wrappers].reverse()) html += closeTag(w.tag) + (w.after ?? '');
  return html + closeTag(tag);
}

function widget(b: Blok, o: RenderOptions, inner: string) {
  return openTag('div', b.css_class, json(b.attrs, {}), editableAttrs(b, o)) + inner + '</div>';
}

const RENDERERS: Record<string, (b: Blok, o: RenderOptions) => string> = {
  section: (b, o) => structural(b, o, 'section'),
  container: (b, o) => structural(b, o, 'div'),
  column: (b, o) => structural(b, o, 'div'),
  wrapper: (b, o) => structural(b, o, 'div'),
  raw_html: b => b.html ?? '',

  heading: (b, o) => widget(b, o, fillTemplate(b.template ?? '', { title: b.title ?? '', link: b.link ?? '' })),
  text_editor: (b, o) => widget(b, o, fillTemplate(b.template ?? '', { content: b.content ?? '' })),
  button: (b, o) => widget(b, o, fillTemplate(b.template ?? '', { text: b.text ?? '', link: b.link ?? '' })),
  image: (b, o) => {
    const src = assetUrl(b.image, o);
    let tpl = b.template ?? '';
    // A replaced image no longer matches the original's resized copies
    if (b.image_original && src !== b.image_original) tpl = tpl.replace(/\s(srcset|sizes)="[^"]*"/g, '');
    return widget(b, o, fillTemplate(tpl, { image: src, alt: b.alt ?? (typeof b.image === 'object' ? b.image?.alt ?? '' : ''), link: b.link ?? '' }));
  },
  widget: (b, o) => widget(b, o, b.html ?? ''),
};

export function renderBlok(b: Blok, o: RenderOptions = {}): string {
  const r = RENDERERS[b?.component];
  if (!r) return b ? `<!-- unknown blok: ${String(b.component).replace(/--/g, '')} -->` : '';
  return r(b, o);
}

export function renderBloks(bloks: Blok[] | undefined, o: RenderOptions = {}): string {
  return (bloks ?? []).map(b => renderBlok(b, o)).join('');
}

/** A `page` or `layout_part` story's content: its outer shell (`wrappers`) around the body. */
export function renderDocument(content: Blok | undefined, o: RenderOptions = {}): string {
  if (!content) return '';
  const wrappers = json<Wrapper[]>(content.wrappers, []);
  let html = '';
  for (const w of wrappers) html += (w.before ?? '') + openTag(w.tag, w.class, w.attrs ?? {});
  html += renderBloks(content.body, o);
  for (const w of [...wrappers].reverse()) html += closeTag(w.tag) + (w.after ?? '');
  return html;
}
