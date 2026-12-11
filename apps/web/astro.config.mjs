// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://lukendigital.com',
  // WordPress URLs all end in a slash (/about-us/), so keep them identical.
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [
    sitemap({ filter: (page) => !/\/404\/?$/.test(page) }),
  ],
  // Old WordPress URLs that no longer exist as pages
  redirects: {
    '/contact/': '/contact-luken-digital/',
    '/feed/': 'https://lukendigital.com/rss.xml',
    '/blog/feed/': 'https://lukendigital.com/rss.xml',
    '/home/': '/',
  },
});
