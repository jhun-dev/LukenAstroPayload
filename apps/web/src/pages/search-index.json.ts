// Search index for /search/ (replaces WordPress's ?s= search): every page and post.
import { getPosts, getPages, renderPage, excerpt, fillBlog } from '../lib/wp';

const text = (html: string) => html
  .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;/g, '’').replace(/&#8211;/g, '–')
  .replace(/\{\{\w+\}\}/g, ' ')
  .replace(/\s+/g, ' ').trim();

export async function GET() {
  const [posts, pages] = await Promise.all([getPosts(), getPages()]);
  const items = [
    ...posts.map(p => ({
      t: p.data.title, u: `/${p.id}/`, i: p.data.heroImage ?? '', a: p.data.heroAlt ?? '',
      d: p.data.pubDate.toISOString(), x: excerpt(p, 55), c: text(p.html).slice(0, 20000),
    })),
    ...Object.values(pages).filter(m => m.slug !== '404').map(m => {
      const html = m.slug === 'blog' ? fillBlog(renderPage(m), posts) : renderPage(m);
      // On WordPress some pages are only found by their title (their text isn't stored in the post content).
      const body = m.searchTitleOnly ? '' : text(html);
      return { t: m.title, u: m.path, i: '', a: '', d: m.date, x: text(html).split(' ').slice(0, 55).join(' '), c: body.slice(0, 20000) };
    }),
  ];
  return new Response(JSON.stringify(items), { headers: { 'Content-Type': 'application/json' } });
}
