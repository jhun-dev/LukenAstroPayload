import rss from '@astrojs/rss';
import { getPosts, excerpt } from '../lib/wp';

export async function GET(context) {
  const posts = await getPosts();
  return rss({
    title: 'Luken Digital',
    description: 'Digital marketing tips from Luken Digital: SEO, AI search, websites, social media and paid ads.',
    site: context.site,
    items: posts.map(post => ({
      title: post.data.title,
      description: post.data.description || excerpt(post, 55),
      pubDate: post.data.pubDate,
      link: `/${post.id}/`,
      categories: post.data.categories,
    })),
  });
}
