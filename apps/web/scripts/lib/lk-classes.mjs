/**
 * Unique class names for the site: every Elementor / Essential Addons / WordPress / custom class
 * gets a short `lk-` name (Luken). One persisted map (scripts/class-map.json) keeps names stable
 * between runs, so HTML, CSS, JS and Storyblok content always agree.
 *
 *   elementor-section            -> lk-section
 *   elementor-element-d711e7a    -> lk-el-d711e7a
 *   elementor-6099               -> lk-doc-6099
 *   elementor-widget-heading     -> lk-w-heading
 *   eael-creative-button--wave   -> lk-cbtn--wave
 *   eael-feature-list-item       -> lk-ea-feature-list-item
 *   e-con / e--ua-blink          -> lk-con / lk--ua-blink
 *   wp-block-image / wp-post-... -> lk-blk-image / lk-wp-post-...
 *   ld-hero / ldq-form           -> lk-hero / lk-q-form
 *   menu-item, post-6099, hero…  -> lk-menu-item, lk-post-6099, lk-c-hero (on a clash)
 *
 * Left unchanged on purpose:
 *   - names already starting with lk-
 *   - Font Awesome (fa, fas, fa-*), third-party widgets that style themselves (ea11y-*, ti-*, calendly-*)
 *   - animation / state names that the runtime adds from Elementor settings (animated, fadeInUp, active, …)
 */
import fs from 'node:fs';
import postcss from 'postcss';

const KEEP = [
  /^lk(-|$)/,
  /^(fa|fas|far|fab|fal|fad)$/, /^fa-/,
  /^(ea11y|ti-|calendly)/,
  /^(animated|animated-slow|animated-fast|active|show|open|reverse|highlighted|focus|focused)$/,
  // Animate.css names (Elementor settings put them on elements at runtime)
  /^(bounce|flash|pulse|rubberBand|shake|headShake|swing|tada|wobble|jello|heartBeat|hinge|jackInTheBox|flip)$/,
  /^(bounce|fade|zoom|slide|rotate|roll|lightSpeed|back|flip)(In|Out)([A-Z][A-Za-z]*)?$/,
];
export const keep = c => KEEP.some(r => r.test(c));

// WordPress core / theme classes: lk-wp-…
const WP_CORE = /^(size-|attachment-|page$|page-|post$|post-|posts-|menu-item|current[-_]|hentry$|type-|status-|format-|category|tag-|site-|entry-|sub-menu$|sub-arrow$|align(left|right|center|full|wide)$|screen-reader-text$|skip-link$|has-|is-|sticky$|nav-|meta-nav$|pagination$|search$|search-results$|archive$|single$|single-|home$|blog$|custom-logo|hello-elementor|ally-default$|rtl$)/;

// Prefixes that CSS matches as substrings ([class*=lk-page-]); generic names must not start with them.
const GUARDED = ['lk-page-', 'lk-size-', 'lk-hidden-', 'lk-animated-item'];

/** Candidate new names, best first. */
export function candidates(c) {
  let m;
  if (c === 'elementor') return ['lk'];
  if ((m = c.match(/^elementor-element-(.+)$/))) return ['lk-el-' + m[1]];
  if (c === 'elementor-element') return ['lk-el'];
  if ((m = c.match(/^elementor-(\d+)$/))) return ['lk-doc-' + m[1]];
  if ((m = c.match(/^elementor-widget-eael-(.+)$/))) return ['lk-w-' + (m[1].startsWith('creative-button') ? 'cbtn' + m[1].slice(15) : 'ea-' + m[1])];
  if ((m = c.match(/^elementor-widget-(.+)$/))) return ['lk-w-' + m[1], 'lk-widget-' + m[1]];
  if ((m = c.match(/^elementor-(.+)$/))) return ['lk-' + m[1], 'lk-elm-' + m[1]];
  if ((m = c.match(/^eael-creative-button(.*)$/))) return ['lk-cbtn' + m[1], 'lk-ea-creative-button' + m[1]];
  if ((m = c.match(/^eael-(.+)$/))) return ['lk-ea-' + m[1]];
  if ((m = c.match(/^e--(.+)$/))) return ['lk--' + m[1], 'lk-e--' + m[1]];
  if ((m = c.match(/^e-(.+)$/))) return ['lk-' + m[1], 'lk-e-' + m[1]];
  if ((m = c.match(/^wp-block-(.+)$/))) return ['lk-blk-' + m[1], 'lk-wp-block-' + m[1]];
  if ((m = c.match(/^wp-(.+)$/))) return ['lk-wp-' + m[1]];
  if ((m = c.match(/^ld-(.+)$/))) return ['lk-' + m[1], 'lk-ld-' + m[1]];
  if ((m = c.match(/^ld([a-z]+)(-.*)?$/))) return ['lk-' + m[1] + (m[2] || ''), 'lk-ld' + m[1] + (m[2] || '')];
  if (WP_CORE.test(c)) return ['lk-wp-' + c];
  if ((m = c.match(/^-(.+)$/))) return ['lk-' + m[1], 'lk-g-' + m[1]];
  const g = 'lk-' + c;
  return GUARDED.some(p => g.startsWith(p)) ? ['lk-g-' + c] : [g, 'lk-g-' + c];
}

/** Rename order: vendor families first so they get the shortest names. */
const rank = c => (/^elementor/.test(c) ? 0 : /^e-/.test(c) ? 1 : /^eael-/.test(c) ? 2 : /^wp-/.test(c) ? 3 : /^ld/.test(c) ? 4 : 5);

export class ClassMap {
  constructor(file) {
    this.file = file;
    this.map = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    this.used = new Set(Object.values(this.map));
  }
  /** Register names (all at once, so ranking is applied). */
  addAll(names) {
    const todo = [...new Set(names)].filter(c => c && !keep(c) && !(c in this.map) && !/[{}]/.test(c) && !this.used.has(c));
    todo.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    // Never hand out a name that is itself an original class still waiting for its own rename.
    const pending = new Set(todo);
    for (const c of todo) {
      const opts = candidates(c);
      let n = opts.find(o => !this.used.has(o) && !pending.has(o));
      for (let i = 2; !n; i++) if (!this.used.has(`${opts[0]}-${i}`)) n = `${opts[0]}-${i}`;
      this.map[c] = n; this.used.add(n);
    }
  }
  get(c) {
    if (!c || keep(c)) return c;
    if (c in this.map) return this.map[c];
    if (/\{\{/.test(c)) { // template placeholders: post-{{ID}} -> lk-post-{{ID}}
      const head = c.split('{{')[0];
      return head ? candidates(head + 'x')[0].slice(0, -1) + c.slice(head.length) : c;
    }
    if (this.used.has(c)) return c; // already renamed
    this.addAll([c]);
    return this.map[c];
  }
  /** Prefix used in [class*=…] / [class^=…] selectors. */
  prefix(p) {
    const cand = candidates(p + 'zz')[0].slice(0, -2);
    const hit = Object.keys(this.map).find(k => k.startsWith(p));
    if (!hit) return /^(elementor|eael|e-|wp-)/.test(p) ? cand : p; // otherwise it matches mid-name and still works
    return this.map[hit].startsWith(cand) ? cand : p;
  }
  save() {
    const sorted = Object.fromEntries(Object.entries(this.map).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(this.file, JSON.stringify(sorted, null, 1) + '\n');
  }
}

/* ---------------------------------------------------------------- IDs */
const VENDOR_ID = /^(elementor-|eael-|mc4wp-)/;
export const idName = id => {
  if (!VENDOR_ID.test(id)) return id;
  if (id.startsWith('elementor-')) return 'lk-' + id.slice(10);
  if (id.startsWith('eael-')) return 'lk-ea-' + id.slice(5);
  return 'lk-' + id;
};

/* ---------------------------------------------------------------- CSS */
export function renameSelector(sel, cm) {
  return sel
    .replace(/\[class([*^~|$]?=)(["']?)([^"'\]]+)\2\]/g, (m, op, q, v) =>
      `[class${op}${q}${op === '~=' ? cm.get(v) : op === '*=' || op === '^=' ? cm.prefix(v) : v}${q}]`)
    .replace(/\.(-?[_a-zA-Z][\w-]*)/g, (m, c) => '.' + cm.get(c))
    .replace(/#(-?[_a-zA-Z][\w-]*)/g, (m, id) => '#' + idName(id));
}
export function renameCss(css, cm) {
  const root = postcss.parse(css);
  root.walkRules(r => {
    if (r.parent?.type === 'atrule' && /keyframes$/i.test(r.parent.name)) return;
    r.selector = renameSelector(r.selector, cm);
  });
  return root.toString();
}

/* ---------------------------------------------------------------- JS (inline scripts / TS) */
/**
 * Renames classes/ids inside JS string literals only, and only names already in the map
 * (so words in URLs such as "connect.facebook.net" are never touched):
 *   '.elementor-tab-title', 'li.ld-open', '#elementor-popup-modal-1'  (selectors)
 *   'elementor-active', 'elementor-message elementor-message-success' (whole-string class lists)
 * Template literals with ${…} are only renamed in their selector parts; dynamic names need a manual look.
 */
export function renameJs(js, cm) {
  const known = c => c in cm.map;
  return js.replace(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g, (m, q, body) => {
    const tokens = body.trim().split(/\s+/);
    // Single words ('yes', 'next', 'svg') are setting values or tags far more often than classes: skip them
    const classy = t => known(t) && /[-_]/.test(t);
    if (body.trim() && !/[${}]/.test(body) && tokens.every(t => classy(t) || (keep(t) && /^[\w-]+$/.test(t))) && tokens.some(classy))
      return q + body.replace(/[^\s]+/g, t => cm.get(t)) + q;
    const out = body
      .replace(/\.(-?[_a-zA-Z][\w-]*)(?![\w-])/g, (x, c, i, s) => {
        const pre = s[i - 1] ?? '';
        return known(c) && (!/\w/.test(pre) || /[-_]/.test(c)) ? '.' + cm.get(c) : x;
      })
      .replace(/(^|[\s,>+~(])#((?:elementor|eael|mc4wp)-[\w-]+)/g, (x, pre, id) => pre + '#' + idName(id));
    return q + out + q;
  });
}

/* ---------------------------------------------------------------- HTML */
const decode = s => s.replace(/&quot;/g, '"').replace(/&#039;|&#39;/g, "'").replace(/&amp;/g, '&');
const classList = (v, cm) => v.replace(/[^\s]+/g, c => cm.get(c));

/** Collect class names (and dynamic ones in embedded CSS) without changing anything. */
export function collectHtml(html, out) {
  for (const m of html.matchAll(/(?<=\s)class=(?:"([^"]*)"|'([^']*)')/g)) (m[1] ?? m[2]).split(/\s+/).forEach(c => c && out.push(c));
  for (const m of html.matchAll(/(?<=\s)class=&quot;(.*?)&quot;/g)) m[1].split(/\s+/).forEach(c => c && out.push(c));
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) collectCss(m[1], out);
}
export function collectCss(css, out) {
  try {
    postcss.parse(css).walkRules(r => { for (const m of r.selector.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) out.push(m[1]); });
  } catch { /* not CSS */ }
}

// An opening tag, allowing "<" and ">" inside quoted attribute values (icons stored in data-* attributes)
const TAG = /<[a-zA-Z][\w:-]*(?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*\s*\/?>/g;

export function renameHtml(html, cm) {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]).filter(id => VENDOR_ID.test(id)));
  return html
    // <style> blocks and inline <script>s first
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (m, a, css, b) => a + renameCss(css, cm) + b)
    .replace(/(<script\b(?![^>]*application\/ld\+json)[^>]*>)([\s\S]*?)(<\/script>)/gi, (m, a, js, b) => a + renameJs(js, cm) + b)
    .replace(TAG, tag => tag
      .replace(/(\sclass=)(["'])([^"']*)\2/g, (m, a, q, v) => a + q + classList(v, cm) + q)
      // HTML stored inside attributes (icons in data-indicator-class, …)
      .replace(/(\sclass=&quot;)(.*?)&quot;/g, (m, a, v) => `${a}${classList(v, cm)}&quot;`)
      .replace(/(\s(?:id|for|aria-controls|aria-labelledby|aria-describedby)=")([^"]+)"/g, (m, a, v) => a + v.split(' ').map(idName).join(' ') + '"')
      .replace(/(\shref="#)([^"]+)"/g, (m, a, v) => (ids.has(v) ? a + idName(v) + '"' : m))
      .replace(/(\sdata-pagination=")([^"]+)"/g, (m, a, v) => a + renameSelector(decode(v), cm) + '"'));
}
