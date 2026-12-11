/**
 * Legacy rich-text node tree → HTML, with the same block classes the migrated WordPress posts use.
 * New posts store HTML directly in Payload (`contentHtml`).
 */
type Mark = { type: string; attrs?: Record<string, any> };
type Node = { type: string; text?: string; attrs?: Record<string, any>; marks?: Mark[]; content?: Node[] };

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function linkHref(a: Record<string, any> = {}) {
  let href = a.href || a.url || '';
  if (a.linktype === 'email' && href && !href.startsWith('mailto:')) href = `mailto:${href}`;
  if (a.linktype === 'story' && a.story?.full_slug) href = `/${a.story.full_slug.replace(/^(pages|posts)\//, '')}/`;
  if (a.anchor) href += `#${a.anchor}`;
  return href;
}

function mark(m: Mark, inner: string) {
  const a = m.attrs ?? {};
  switch (m.type) {
    case 'bold': return `<strong>${inner}</strong>`;
    case 'italic': return `<em>${inner}</em>`;
    case 'strike': return `<s>${inner}</s>`;
    case 'underline': return `<u>${inner}</u>`;
    case 'code': return `<code>${inner}</code>`;
    case 'superscript': return `<sup>${inner}</sup>`;
    case 'subscript': return `<sub>${inner}</sub>`;
    case 'highlight': return `<mark>${inner}</mark>`;
    case 'styled': return `<span class="${esc(a.class)}">${inner}</span>`;
    case 'anchor': return `<span id="${esc(a.id)}">${inner}</span>`;
    case 'link': {
      const target = a.target ? ` target="${esc(a.target)}"${a.target === '_blank' ? ' rel="noopener"' : ''}` : '';
      return `<a href="${esc(linkHref(a))}"${target}>${inner}</a>`;
    }
    default: return inner;
  }
}

function node(n: Node): string {
  const kids = () => (n.content ?? []).map(node).join('');
  const a = n.attrs ?? {};
  switch (n.type) {
    case 'doc': return kids();
    case 'text': return (n.marks ?? []).reduce((s, m) => mark(m, s), esc(n.text));
    case 'paragraph': return `<p class="lk-blk-paragraph">${kids()}</p>\n`;
    case 'heading': return `<h${a.level ?? 2} class="lk-blk-heading">${kids()}</h${a.level ?? 2}>\n`;
    case 'bullet_list': return `<ul class="lk-blk-list">${kids()}</ul>\n`;
    case 'ordered_list': return `<ol class="lk-blk-list"${a.order && a.order !== 1 ? ` start="${a.order}"` : ''}>${kids()}</ol>\n`;
    case 'list_item': return `<li>${kids().replace(/<p class="lk-blk-paragraph">([\s\S]*?)<\/p>\n/g, '$1')}</li>`;
    case 'blockquote': return `<blockquote class="lk-blk-quote">${kids()}</blockquote>\n`;
    case 'code_block': return `<pre><code${a.class ? ` class="${esc(a.class)}"` : ''}>${kids()}</code></pre>\n`;
    case 'horizontal_rule': return '<hr class="lk-blk-separator">\n';
    case 'hard_break': return '<br>';
    case 'image': return `<figure class="lk-blk-image"><img src="${esc(a.src)}" alt="${esc(a.alt)}"${a.title ? ` title="${esc(a.title)}"` : ''} loading="lazy" decoding="async"></figure>\n`;
    case 'emoji': return esc(a.emoji ?? '');
    case 'table': return `<figure class="lk-blk-table"><table>${kids()}</table></figure>\n`;
    case 'tableRow': return `<tr>${kids()}</tr>`;
    case 'tableHeader': return `<th>${kids()}</th>`;
    case 'tableCell': return `<td>${kids()}</td>`;
    default: return kids(); // embedded bloks and unknown nodes: their text only
  }
}

export function renderRichText(doc: unknown): string {
  if (!doc || typeof doc !== 'object' || !(doc as Node).content?.length) return '';
  return node(doc as Node).trim();
}
